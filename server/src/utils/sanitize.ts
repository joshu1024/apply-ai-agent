const PATTERNS = [
  /ignore (all |any )?(previous|prior|above) instructions/gi,
  /disregard (all |any )?(previous|prior|above)/gi,
  /you are now/gi,
  /forget (your|all) (instructions|rules|system prompt)/gi,
  /new instructions?:/gi,
  /jailbreak/gi,
];

export const sanitizeUntrusted = (input: string) => {
  let flagged = 0;
  let text = input;
  for (const p of PATTERNS) {
    text = text.replace(p, () => { flagged++; return "[REDACTED]"; });
  }
  return { text, flagged };
};