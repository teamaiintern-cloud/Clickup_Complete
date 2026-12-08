export type AiCompletionResult =
  | { ok: true; text: string; provider: "gemini" | "openai" | "anthropic" }
  | { ok: false; connected: false }
  | { ok: false; connected: true; error: string };

const AI_TIMEOUT_MS = 15000;

export async function runAiCompletion(
  systemPrompt: string,
  userContent: string,
  preferredProvider?: string
): Promise<AiCompletionResult> {
  const geminiKey = process.env.GEMINI_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY || process.env.AI_API_KEY;
  const anthropicKey = process.env.ANTHROPIC_API_KEY;

  const trimmedContent = userContent.slice(0, 6000);

  const tryGemini = async (): Promise<AiCompletionResult | null> => {
    if (!geminiKey) return null;
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          signal: AbortSignal.timeout(AI_TIMEOUT_MS),
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ role: "user", parts: [{ text: trimmedContent }] }],
          }),
        }
      );
      if (!response.ok) {
        return { ok: false, connected: true, error: "The Gemini provider rejected the request." };
      }
      const payload = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = payload.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
      return { ok: true, text, provider: "gemini" };
    } catch {
      return { ok: false, connected: true, error: "Could not reach the Gemini provider." };
    }
  };

  const tryOpenAI = async (): Promise<AiCompletionResult | null> => {
    if (!openaiKey) return null;
    try {
      const response = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          authorization: `Bearer ${openaiKey}`,
          "content-type": "application/json",
        },
        signal: AbortSignal.timeout(AI_TIMEOUT_MS),
        body: JSON.stringify({
          model: "gpt-4o-mini",
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: trimmedContent },
          ],
        }),
      });
      if (!response.ok) {
        return { ok: false, connected: true, error: "The OpenAI provider rejected the request." };
      }
      const payload = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      return { ok: true, text: payload.choices?.[0]?.message?.content ?? "", provider: "openai" };
    } catch {
      return { ok: false, connected: true, error: "Could not reach the OpenAI provider." };
    }
  };

  const tryAnthropic = async (): Promise<AiCompletionResult | null> => {
    if (!anthropicKey) return null;
    try {
      const response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "x-api-key": anthropicKey,
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
        },
        signal: AbortSignal.timeout(AI_TIMEOUT_MS),
        body: JSON.stringify({
          model: "claude-3-5-haiku-latest",
          max_tokens: 512,
          system: systemPrompt,
          messages: [{ role: "user", content: trimmedContent }],
        }),
      });
      if (!response.ok) {
        return { ok: false, connected: true, error: "The Anthropic provider rejected the request." };
      }
      const payload = (await response.json()) as {
        content?: Array<{ type?: string; text?: string }>;
      };
      const text = payload.content?.find((c) => c.type === "text")?.text ?? "";
      return { ok: true, text, provider: "anthropic" };
    } catch {
      return { ok: false, connected: true, error: "Could not reach the Anthropic provider." };
    }
  };

  const order =
    preferredProvider === "openai"
      ? [tryOpenAI, tryGemini, tryAnthropic]
      : preferredProvider === "anthropic"
        ? [tryAnthropic, tryGemini, tryOpenAI]
        : [tryGemini, tryOpenAI, tryAnthropic];

  for (const runner of order) {
    const result = await runner();
    if (result) return result;
  }

  return { ok: false, connected: false };
}
