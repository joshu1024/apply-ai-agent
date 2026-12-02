import { fetch, type Response } from "undici";
import * as cheerio from "cheerio";
import { AppError, RunAbortedError } from "../utils/AppError.js";
import { assertSafeUrl, fetchError, guardedDispatcher } from "../utils/ssrf.js";

const MAX_BYTES = 1_000_000, MAX_REDIRECTS = 3, TIMEOUT_MS = 8000, MIN_TEXT = 200, MAX_TEXT = 12000;

const readLimited = async (res: Response) => {
  const reader = res.body!.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.length;
    if (received > MAX_BYTES) { await reader.cancel(); throw fetchError(); }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf-8");
};

export const fetchJobPage = async (rawUrl: string,runSignal?:AbortSignal) => {
  let url = assertSafeUrl(rawUrl);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let res: Response;
    const signal = AbortSignal.any([AbortSignal.timeout(TIMEOUT_MS), ...(runSignal ? [runSignal] : [])]);
  
    try {
      res = await fetch(url, {
        redirect: "manual",
        dispatcher: guardedDispatcher,
        signal,
        headers: { "User-Agent": "Mozilla/5.0 (compatible; ApplyAI/1.0)", Accept: "text/html,text/plain" },
      });
    } catch { if (runSignal?.aborted) {
    throw new RunAbortedError();
  }

  throw fetchError(); }

    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const location = res.headers.get("location");
      if (!location) throw fetchError();
      await res.body?.cancel();
      url = assertSafeUrl(new URL(location, url).toString());
      continue;
    }
    if (!res.ok) throw fetchError();
    if (!/text\/html|text\/plain|application\/xhtml\+xml/.test(res.headers.get("content-type") ?? "")) throw fetchError();

    const $ = cheerio.load(await readLimited(res));
    const title = $("title").first().text().trim();
    $("script, style, noscript, nav, footer, aside, iframe, svg, form").remove();
    const root = $("main").length ? $("main") : $("article").length ? $("article") : $("body");
    const text = `${title}. ${root.text()}`.replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);

    if (text.length < MIN_TEXT) {
      throw new AppError(422, "That page has too little readable text. Many job sites block automated access or load content with JavaScript. Paste the job text instead.");
    }
    return { text, finalUrl: url.toString() };
  }
  throw fetchError();
};