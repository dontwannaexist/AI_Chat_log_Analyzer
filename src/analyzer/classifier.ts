import type { PromptCategory, PromptClassification } from './types.ts';

export const CATEGORY_LABELS: Record<PromptCategory, string> = {
  code_generation: 'Code Generation',
  debugging_troubleshooting: 'Debugging & Troubleshooting',
  code_review_refactoring: 'Code Review & Refactoring',
  writing_editing: 'Writing & Editing',
  summarization_extraction: 'Summarization & Extraction',
  analysis_research: 'Analysis & Research',
  explanation_learning: 'Explanation & Learning',
  brainstorming_ideation: 'Brainstorming & Ideation',
  translation_localization: 'Translation & Localization',
  data_math: 'Data & Math',
  planning_workflow: 'Planning & Workflow',
  general_chat: 'General Chat',
};

interface SignalRule {
  pattern: RegExp;
  weight: number;
  label: string;
}

const CATEGORY_RULES: Record<Exclude<PromptCategory, 'general_chat'>, SignalRule[]> = {
  debugging_troubleshooting: [
    {
      pattern:
        /\b(traceback|stack\s*trace|typeerror|referenceerror|syntaxerror|nullpointerexception|segfault|unhandled\s+rejection|errno|exit\s+code|exception|crash(?:es|ed|ing)?)\b/i,
      weight: 4.0,
      label: 'error/exception signature',
    },
    {
      pattern:
        /\b(debug|fix\s+(?:this|the|my|a)\s+(?:bug|error|issue|crash|failing|broken)|why\s+(?:is|does|did)\s+.*?(?:fail|break|throw|crash|return\s+(?:null|undefined|nan|404|500|403|401))|not\s+working|failing\s+test|broken\s+build)\b/i,
      weight: 3.5,
      label: 'debugging intent',
    },
    {
      pattern:
        /\b(error\s*:|failed\s+to|cannot\s+read\s+propert|undefined\s+is\s+not|enoent|econnrefused|cors\s+error|status\s+(?:4\d\d|5\d\d))\b/i,
      weight: 3.0,
      label: 'runtime failure message',
    },
    {
      pattern: /\b(troubleshoot|diagnose|root\s+cause|bug|regression|workaround)\b/i,
      weight: 2.0,
      label: 'troubleshooting keyword',
    },
  ],

  code_generation: [
    {
      pattern:
        /\b(write|create|build|implement|generate|code|scaffold|make)\s+(?:a|an|the|me\s+a)?\s*(?:[\w-]+\s+){0,3}(?:function|script|class|component|module|api|endpoint|cli|query|sql|regex|hook|test|tests|unit\s+test|dockerfile|parser|crawler|algorithm|program|bot|migration|schema)\b/i,
      weight: 4.0,
      label: 'code creation request',
    },
    {
      pattern:
        /\b(in\s+(?:typescript|javascript|python|go|golang|rust|java|c\+\+|c#|ruby|php|sql|bash|shell|swift|kotlin)|using\s+(?:react|next\.?js|express|fastapi|django|tailwind|postgres|sqlite|pandas|numpy))\b/i,
      weight: 2.2,
      label: 'programming language/framework',
    },
    {
      pattern:
        /\b(boilerplate|starter\s+code|code\s+snippet|example\s+implementation|regex\s+(?:to|for|that)|sql\s+query|bash\s+one-?liner)\b/i,
      weight: 3.0,
      label: 'snippet/implementation cue',
    },
    {
      pattern: /\b(add\s+(?:unit\s+)?tests|write\s+tests|implement\s+pagination|add\s+error\s+handling|add\s+validation)\b/i,
      weight: 2.5,
      label: 'feature/test implementation',
    },
  ],

  code_review_refactoring: [
    {
      pattern:
        /\b(refactor|code\s+review|review\s+(?:this|my|the)\s+(?:code|pr|pull\s+request|function|diff|implementation)|optimize\s+(?:this|the|my)\s+(?:code|query|function|loop|performance)|clean\s+up\s+(?:this|the)\s+code)\b/i,
      weight: 4.0,
      label: 'refactor/review request',
    },
    {
      pattern:
        /\b(make\s+(?:this|it)\s+more\s+(?:idiomatic|readable|maintainable|performant|type-?safe)|simplify\s+this\s+(?:function|code|logic)|convert\s+this\s+to\s+(?:typescript|async\/await|hooks)|security\s+audit|spot\s+(?:any\s+)?issues)\b/i,
      weight: 3.2,
      label: 'code quality improvement',
    },
    {
      pattern: /\b(explain\s+what\s+this\s+(?:code|function|regex|query)\s+does|walk\s+me\s+through\s+this\s+code)\b/i,
      weight: 3.0,
      label: 'code walkthrough request',
    },
  ],

  translation_localization: [
    {
      pattern:
        /\b(translate|translation|localize|localization)\b.*?\b(into|to|from)\s+(?:spanish|french|german|japanese|chinese|mandarin|korean|italian|portuguese|arabic|hindi|russian|dutch|swedish|polish|english|turkish|vietnamese)\b/i,
      weight: 4.5,
      label: 'explicit translation target',
    },
    {
      pattern:
        /\b(how\s+do\s+you\s+say|what\s+does\s+["'“].+?["'”]\s+mean\s+in|translate\s+this|translate\s+the\s+following)\b/i,
      weight: 3.5,
      label: 'translation phrasing',
    },
    {
      pattern: /\b(i18n|locale\s+strings|bilingual|native-?sounding\s+translation)\b/i,
      weight: 2.5,
      label: 'localization keyword',
    },
  ],

  summarization_extraction: [
    {
      pattern:
        /\b(summarize|summary|tl;?dr|condense|distill|key\s+takeaways|executive\s+summary|recap|bullet\s+points?\s+(?:of|from))\b/i,
      weight: 4.0,
      label: 'summarization request',
    },
    {
      pattern:
        /\b(extract\s+(?:all|the)?\s*(?:action\s+items|entities|dates|names|emails|fields|json|key\s+facts|metrics|quotes|data)|parse\s+this\s+(?:text|email|invoice|transcript)\s+into\s+(?:json|csv|a\s+table))\b/i,
      weight: 4.0,
      label: 'structured extraction request',
    },
    {
      pattern: /\b(meeting\s+notes|transcript\s+below|article\s+below|highlights\s+from)\b/i,
      weight: 2.0,
      label: 'source digest cue',
    },
  ],

  writing_editing: [
    {
      pattern:
        /\b(write|draft|compose|craft)\s+(?:a|an|the|me\s+a)?\s*(?:[\w-]+\s+){0,3}(?:email|message|letter|blog\s+post|article|essay|announcement|release\s+notes|readme|documentation|proposal|cover\s+letter|postmortem|newsletter|press\s+release|linkedin\s+post|tweet|copy|script|speech)\b/i,
      weight: 4.0,
      label: 'writing/drafting request',
    },
    {
      pattern:
        /\b(rewrite|proofread|copyedit|polish|edit\s+this|improve\s+the\s+(?:tone|clarity|grammar|phrasing|flow)|make\s+(?:it|this)\s+(?:more\s+(?:concise|formal|friendly|professional|persuasive)|shorter|clearer)|fix\s+(?:the\s+)?grammar)\b/i,
      weight: 3.5,
      label: 'editing/rewriting cue',
    },
    {
      pattern: /\b(tone\s+of\s+voice|subject\s+line|call\s+to\s+action|headline|tagline)\b/i,
      weight: 2.0,
      label: 'copywriting term',
    },
  ],

  analysis_research: [
    {
      pattern:
        /\b(compare|comparison|pros\s+and\s+cons|trade-?offs?|evaluate|benchmark|versus|\bvs\.?\b|which\s+(?:is\s+better|should\s+(?:i|we)\s+choose|option\s+makes\s+more\s+sense))\b/i,
      weight: 3.5,
      label: 'comparative evaluation',
    },
    {
      pattern:
        /\b(analyze|analysis|assess|critique|swot|market\s+research|competitive\s+landscape|architecture\s+decision|risk\s+assessment|deep\s+dive)\b/i,
      weight: 3.2,
      label: 'analytical request',
    },
    {
      pattern: /\b(recommend(?:ation)?s?\s+for|best\s+practices\s+for|what\s+are\s+the\s+risks)\b/i,
      weight: 2.2,
      label: 'advisory/research cue',
    },
  ],

  explanation_learning: [
    {
      pattern:
        /\b(explain|how\s+does\s+.+?\s+work|what\s+is\s+(?:a|an|the)\s+|what\s+are\s+|difference\s+between|eli5|teach\s+me|help\s+me\s+understand|walk\s+me\s+through\s+how|why\s+do(?:es)?\s+.+?\s+exist)\b/i,
      weight: 3.5,
      label: 'conceptual explanation request',
    },
    {
      pattern: /\b(intuition\s+behind|analogy|mental\s+model|tutorial|beginner\s+guide|definition\s+of)\b/i,
      weight: 2.5,
      label: 'learning cue',
    },
  ],

  brainstorming_ideation: [
    {
      pattern:
        /\b(brainstorm|give\s+me\s+\d+\s+ideas|suggest\s+(?:some\s+)?(?:names|ideas|topics|titles|features|angles|slogans)|come\s+up\s+with|ideate|creative\s+ways\s+to)\b/i,
      weight: 4.0,
      label: 'ideation/brainstorming request',
    },
    {
      pattern: /\b(name\s+ideas|product\s+names|story\s+ideas|workshop\s+activities|what\s+could\s+we\s+build)\b/i,
      weight: 3.0,
      label: 'creative ideation cue',
    },
  ],

  data_math: [
    {
      pattern:
        /\b(calculate|compute|solve\s+for|equation|probability|standard\s+deviation|regression|p-?value|compound\s+interest|roi|margin|percentile|derivative|integral|matrix|bayes|statistics|excel\s+formula|google\s+sheets?\s+formula|pivot\s+table)\b/i,
      weight: 3.8,
      label: 'math/data computation',
    },
    {
      pattern: /\b(csv|dataset|cohort|funnel\s+conversion|forecast|unit\s+economics|amortization|variance)\b/i,
      weight: 2.2,
      label: 'quantitative data cue',
    },
  ],

  planning_workflow: [
    {
      pattern:
        /\b(create\s+a\s+(?:plan|roadmap|schedule|checklist|itinerary|agenda|timeline|sprint\s+plan|project\s+plan|onboarding\s+plan)|step-?by-?step\s+(?:plan|checklist|rollout)|milestones|action\s+plan|work\s+breakdown)\b/i,
      weight: 4.0,
      label: 'planning/roadmap request',
    },
    {
      pattern: /\b(prioritize\s+(?:these|our)\s+tasks|weekly\s+schedule|launch\s+checklist|retrospective\s+agenda|okr|okrs|kpi|kpis)\b/i,
      weight: 3.0,
      label: 'workflow/organization cue',
    },
  ],
};

const CLOSING_CHAT_RE =
  /^\s*(?:thanks?(?:\s+a\s+lot|\s+so\s+much|\s+very\s+much)?|thank\s+you|thx|ty|got\s+it|makes\s+sense|looks\s+good|sounds\s+good|perfect|awesome|great|cool|ok(?:ay)?|hi|hello|hey|good\s+(?:morning|afternoon|evening))[\s!.?]*$/i;

const FOLLOWUP_START_RE =
  /^\s*(?:now|also|and|next|ok(?:ay)?,?\s+(?:now|can)|great,?\s+(?:now|can)|can\s+you\s+(?:also|now|make|add|change|update)|could\s+you\s+(?:also|now|make|add)|make\s+it|update\s+it|add\s+|change\s+|try\s+|what\s+about|how\s+about|do\s+the\s+same)/i;

export function classifyPrompt(
  promptText: string,
  previousCategory?: PromptCategory,
): PromptClassification {
  const trimmed = promptText.trim();

  // Pure greetings or brief acknowledgments are always general_chat.
  if (CLOSING_CHAT_RE.test(trimmed)) {
    return {
      category: 'general_chat',
      label: CATEGORY_LABELS.general_chat,
      confidence: 0.92,
      matchedSignals: ['greeting/acknowledgment'],
    };
  }

  const scores = new Map<Exclude<PromptCategory, 'general_chat'>, number>();
  const signals = new Map<Exclude<PromptCategory, 'general_chat'>, string[]>();

  for (const [category, rules] of Object.entries(CATEGORY_RULES) as Array<
    [Exclude<PromptCategory, 'general_chat'>, SignalRule[]]
  >) {
    let total = 0;
    const matched: string[] = [];

    for (const rule of rules) {
      if (rule.pattern.test(trimmed)) {
        total += rule.weight;
        matched.push(rule.label);
      }
    }

    if (total > 0) {
      scores.set(category, total);
      signals.set(category, matched);
    }
  }

  // Structural heuristics: fenced code blocks & stack trace lines
  const hasCodeFence = /```[\s\S]*?```/.test(trimmed);
  if (hasCodeFence) {
    const hasErrorInCode =
      /\b(error|exception|traceback|at\s+[\w.$]+\s*\([^)]+:\d+:\d+\)|failed|cannot\s+find)\b/i.test(
        trimmed,
      );
    if (hasErrorInCode) {
      scores.set(
        'debugging_troubleshooting',
        (scores.get('debugging_troubleshooting') ?? 0) + 2.5,
      );
      signals.set('debugging_troubleshooting', [
        ...(signals.get('debugging_troubleshooting') ?? []),
        'code block with error output',
      ]);
    } else if (
      (scores.get('code_review_refactoring') ?? 0) > 0 ||
      (scores.get('debugging_troubleshooting') ?? 0) > 0
    ) {
      // Boost existing code-focused intent
      const target =
        (scores.get('code_review_refactoring') ?? 0) >=
        (scores.get('debugging_troubleshooting') ?? 0)
          ? 'code_review_refactoring'
          : 'debugging_troubleshooting';
      scores.set(target, (scores.get(target) ?? 0) + 1.5);
    } else {
      scores.set('code_generation', (scores.get('code_generation') ?? 0) + 1.2);
      signals.set('code_generation', [
        ...(signals.get('code_generation') ?? []),
        'contains code block',
      ]);
    }
  }

  const ranked = [...scores.entries()].sort((a, b) => b[1] - a[1]);

  if (ranked.length > 0 && ranked[0][1] >= 2.0) {
    const [topCategory, topScore] = ranked[0];
    const second = ranked[1];
    const margin = second ? topScore - second[1] : topScore;
    const confidence = Math.min(
      0.98,
      Math.max(0.5, Number((0.45 + Math.min(topScore, 8) * 0.055 + Math.min(margin, 3) * 0.03).toFixed(2))),
    );

    return {
      category: topCategory,
      label: CATEGORY_LABELS[topCategory],
      confidence,
      ...(second && second[1] >= 2.0 ? { secondaryCategory: second[0] } : {}),
      matchedSignals: signals.get(topCategory) ?? [],
    };
  }

  // Short iterative follow-ups inherit the prior turn's category if available.
  const wordCount = trimmed.split(/\s+/).length;
  if (
    previousCategory &&
    previousCategory !== 'general_chat' &&
    wordCount <= 20 &&
    (FOLLOWUP_START_RE.test(trimmed) || ranked.length === 0)
  ) {
    return {
      category: previousCategory,
      label: CATEGORY_LABELS[previousCategory],
      confidence: 0.62,
      matchedSignals: ['iterative follow-up to previous prompt'],
      inheritedFromPrevious: true,
    };
  }

  if (ranked.length > 0) {
    const [topCategory, topScore] = ranked[0];
    return {
      category: topCategory,
      label: CATEGORY_LABELS[topCategory],
      confidence: Number(Math.min(0.65, 0.4 + topScore * 0.1).toFixed(2)),
      matchedSignals: signals.get(topCategory) ?? [],
    };
  }

  return {
    category: 'general_chat',
    label: CATEGORY_LABELS.general_chat,
    confidence: 0.5,
    matchedSignals: ['no specialized intent signal matched'],
  };
}
