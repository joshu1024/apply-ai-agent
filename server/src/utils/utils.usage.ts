import type { Usage } from "../services/llm.service.js";

export const usageMeter = () => {
  const t: Usage = { promptTokens: 0, completionTokens: 0 };
  return {
    add: (u: Usage) => { t.promptTokens += u.promptTokens; t.completionTokens += u.completionTokens; },
    total: (): Usage => ({ ...t }),
  };
};