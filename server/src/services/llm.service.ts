
import { AppError } from "../utils/AppError.js";

const sleep = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));

export const chat = async (opts: {
  system: string;
  user: string;
  maxTokens?: number;
}) => {
  console.log(
    "Groq API key loaded:",
    Boolean(process.env.GROQ_API_KEY)
  );

  const model = process.env.GROQ_MODEL || "openai/gpt-oss-20b";

  console.log("Groq model:", model);

  for (let attempt = 0; attempt < 3; attempt++) {
    let res: Response | null = null;

    try {
      res = await fetch(
        "https://api.groq.com/openai/v1/chat/completions",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model,
            temperature: 0,
            max_tokens: opts.maxTokens ?? 3000,
            stream: false,
            messages: [
              { role: "system", content: opts.system },
              { role: "user", content: opts.user },
            ],
          }),
          signal: AbortSignal.timeout(45_000),
        }
      );
    } catch (error: unknown) {
      console.error("Groq network error:", error);
    }

    if (res?.ok) {
      const data = (await res.json()) as any;

      return {
        text: data.choices?.[0]?.message?.content ?? "",
        tokens: data.usage?.total_tokens ?? 0,
      };
    }

    // Read the error response from Groq.
    let errorDetails = "";

    if (res) {
      errorDetails = await res.text();

      console.error("Groq HTTP status:", res.status);
      console.error("Groq error details:", errorDetails);
    }

    const retryable =
      !res || res.status === 429 || res.status >= 500;

    if (!retryable || attempt === 2) break;

    const delay = 2 ** attempt * 1000;

    console.log(
      `Retrying Groq request in ${delay / 1000} seconds...`
    );

    await sleep(delay);
  }

  throw new AppError(
    502,
    "The AI service is unavailable right now. Please try again."
  );
};
